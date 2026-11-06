import { Controller, Post, Body, Get, Patch, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { SignupDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('signup')
  @ApiOperation({ summary: 'Register a new user and initialize workspace' })
  signup(@Body() dto: SignupDto) {
    return this.authService.signup(dto);
  }

  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Login with email and password' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Get current user profile' })
  getMe(
    @CurrentUser() user: AuthenticatedUser | null,
    @Query('userId') queryUserId?: string,
  ) {
    const targetUserId = user?.id || queryUserId || 'demo-user';
    return this.authService.getMe(targetUserId);
  }

  @ApiBearerAuth()
  @Patch('profile')
  @ApiOperation({ summary: 'Update user profile details' })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body() dto: UpdateProfileDto,
    @Body('userId') bodyUserId?: string,
  ) {
    const targetUserId = user?.id || bodyUserId || 'demo-user';
    return this.authService.updateProfile(targetUserId, dto);
  }

  @ApiBearerAuth()
  @Get('team')
  @ApiOperation({ summary: 'List team members in a workspace' })
  getTeamMembers(
    @CurrentUser() user: AuthenticatedUser | null,
    @Query('workspaceId') workspaceId?: string,
  ) {
    const targetWorkspaceId = workspaceId || user?.activeWorkspaceId || 'default';
    return this.authService.getTeamMembers(targetWorkspaceId);
  }
}
